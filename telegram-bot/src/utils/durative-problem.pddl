(define (problem plan-tasks)
    (:domain tasks-pddlplus)

    (:objects
        t1 t2 t3 - task
    )

    (:init
        (not-started t1)
        (not-started t2)
        (not-started t3)

        ;; Durades
        (= (task-duration t1) 5.0)
        (= (task-duration t2) 3.0)
        (= (task-duration t3) 4.0)

        ;; Inicialitzem el temps gastat a 0 per evitar errors
        (= (time-spent t1) 0.0)
        (= (time-spent t2) 0.0)
        (= (time-spent t3) 0.0)

        ;; Dependències: T2 i T3 van després de T1
        (depends-on t2 t1)
        (depends-on t3 t1)
    )

    (:goal
        (and
            (completed t1)
            (completed t2)
            (completed t3)
        )
    )

    ;; ENHSP sap que ha d'optimitzar el temps de procés
    (:metric minimize (total-time))
)